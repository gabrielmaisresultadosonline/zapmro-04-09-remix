import { useEffect, useState } from 'react';
import { Clock, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type TimingPatch = { ai_response_delay_mode: string; ai_response_delay_seconds: number };

export function AiResponseTimingSettings({ mode, seconds, saving, onSave }: {
  mode: string; seconds: number; saving: boolean; onSave: (patch: TimingPatch) => Promise<void>;
}) {
  const [draftMode, setDraftMode] = useState(mode);
  const [unit, setUnit] = useState(seconds >= 60 && seconds % 60 === 0 ? 'minutes' : 'seconds');
  const [amount, setAmount] = useState(String(unit === 'minutes' ? seconds / 60 : seconds));
  useEffect(() => {
    const nextUnit = seconds >= 60 && seconds % 60 === 0 ? 'minutes' : 'seconds';
    setDraftMode(mode); setUnit(nextUnit); setAmount(String(nextUnit === 'minutes' ? seconds / 60 : seconds));
  }, [mode, seconds]);
  const total = Number(amount) * (unit === 'minutes' ? 60 : 1);
  const valid = amount.trim() !== '' && Number.isInteger(total) && total >= 1 && total <= 86400;
  return (
    <section className="space-y-4 border-y py-5">
      <h3 className="flex items-center gap-2 text-sm font-bold"><Clock className="h-4 w-4 text-primary" />Tempo de resposta</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="ai-response-mode">Espera antes de responder</Label>
          <Select value={draftMode} onValueChange={setDraftMode}>
            <SelectTrigger id="ai-response-mode"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="default">Padrão — 15s / 20s</SelectItem><SelectItem value="custom">Personalizado</SelectItem></SelectContent>
          </Select>
        </div>
        {draftMode === 'custom' && <div className="space-y-2">
          <Label htmlFor="ai-response-duration">Tempo de espera</Label>
          <div className="flex gap-2">
            <Input id="ai-response-duration" type="number" min={unit === 'minutes' ? 1 / 60 : 1} max={unit === 'minutes' ? 1440 : 86400} step="any" value={amount} onChange={e => setAmount(e.target.value)} className="min-w-0 flex-1" />
            <Select value={unit} onValueChange={next => { if (valid) setAmount(String(next === 'minutes' ? total / 60 : total)); setUnit(next); }}>
              <SelectTrigger aria-label="Unidade do tempo de resposta" className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="seconds">Segundos</SelectItem><SelectItem value="minutes">Minutos</SelectItem></SelectContent>
            </Select>
          </div>
        </div>}
      </div>
      <p className="text-xs text-muted-foreground">{draftMode === 'default'
        ? 'Primeira mensagem: 15 segundos. Cada nova mensagem durante a espera reinicia a contagem de 20 segundos. A resposta sai quando esse período termina sem novas mensagens.'
        : 'Cada nova mensagem reinicia o tempo escolhido. A resposta sai após esse período sem novas mensagens.'}</p>
      {draftMode === 'custom' && !valid && <p role="alert" className="text-xs text-destructive">Escolha um tempo entre 1 segundo e 24 horas, equivalente a segundos inteiros.</p>}
      <div className="flex justify-end"><Button size="sm" disabled={saving || (draftMode === 'custom' && !valid)} onClick={() => onSave({ ai_response_delay_mode: draftMode, ai_response_delay_seconds: draftMode === 'custom' ? total : 15 })}><Save className="mr-2 h-4 w-4" />Salvar tempo</Button></div>
    </section>
  );
}