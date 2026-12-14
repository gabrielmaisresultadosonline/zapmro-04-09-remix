import { useState, type FormEvent } from 'react';
import { ExternalLink, Eye, EyeOff, KeyRound, Loader2, Save } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface ApiKeySettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  onValueChange: (value: string) => void;
  /** Deve validar e persistir a chave. A janela só fecha quando retorna true. */
  onSave: () => Promise<boolean>;
}

/** Abre a configuração sobre a tela atual, sem desmontar templates, fluxos ou outros editores. */
export function ApiKeySettingsDialog({
  open,
  onOpenChange,
  value,
  onValueChange,
  onSave,
}: ApiKeySettingsDialogProps) {
  const [showKey, setShowKey] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    if (submitting) return;
    setError(null);
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!value.trim()) {
      setError('Cole o token da API antes de salvar.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const saved = await onSave();
      if (saved) {
        onOpenChange(false);
      } else {
        setError('Não foi possível salvar este token. Confira a chave e tente novamente.');
      }
    } catch {
      setError('Não foi possível salvar este token. Confira a chave e tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6">
            <KeyRound className="h-5 w-5 shrink-0 text-primary" />
            Configurar token da API
          </DialogTitle>
          <DialogDescription>
            Cole e salve sua chave da OpenAI. Ao concluir, esta janela fecha e você continua exatamente onde parou.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="api-key-dialog-input">Chave da OpenAI</Label>
            <div className="relative">
              <Input
                id="api-key-dialog-input"
                type={showKey ? 'text' : 'password'}
                value={value}
                onChange={(event) => {
                  onValueChange(event.target.value);
                  setError(null);
                }}
                placeholder="sk-..."
                autoComplete="off"
                autoFocus
                disabled={submitting}
                aria-invalid={!!error}
                aria-describedby={error ? 'api-key-dialog-error' : 'api-key-dialog-help'}
                className="pr-11"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-1 top-1 h-8 w-8"
                onClick={() => setShowKey((current) => !current)}
                aria-label={showKey ? 'Ocultar token' : 'Mostrar token'}
                disabled={submitting}
              >
                {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>
            {error ? (
              <p id="api-key-dialog-error" role="alert" className="text-sm font-medium text-destructive">
                {error}
              </p>
            ) : (
              <p id="api-key-dialog-help" className="text-xs text-muted-foreground">
                A chave será testada antes de salvar. Se estiver incorreta, esta janela continuará aberta.
              </p>
            )}
          </div>

          <a
            href="https://platform.openai.com/api-keys"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Criar ou renovar a chave na OpenAI
            <ExternalLink className="h-3.5 w-3.5" />
          </a>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {submitting ? 'Validando e salvando...' : 'Salvar token'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
