/** Regras do agendamento de início do disparo por template (roda na nuvem via next_run_at). */
export type ScheduleResult = { ok: true; startAt: Date; scheduled: boolean } | { ok: false; error: string };

/** Converte o valor do campo "datetime-local" no horário de início do disparo. */
export function resolveBroadcastStart(enabled: boolean, localValue: string, now: Date = new Date()): ScheduleResult {
  if (!enabled) return { ok: true, startAt: now, scheduled: false };
  const value = String(localValue || '').trim();
  if (!value) return { ok: false, error: 'Escolha a data e o horário de início do disparo.' };
  const startAt = new Date(value);
  if (Number.isNaN(startAt.getTime())) return { ok: false, error: 'Data ou horário inválido.' };
  if (startAt.getTime() <= now.getTime() + 60_000) {
    return { ok: false, error: 'Escolha um horário pelo menos 1 minuto no futuro.' };
  }
  return { ok: true, startAt, scheduled: true };
}

/** Ao retomar uma campanha pausada, mantém o horário agendado se ele ainda não chegou. */
export function resumeRunAt(nextRunAt: string | null | undefined, now: Date = new Date()): string {
  const t = nextRunAt ? Date.parse(nextRunAt) : NaN;
  return !Number.isNaN(t) && t > now.getTime() ? new Date(t).toISOString() : now.toISOString();
}

/** Campanha ainda aguardando o horário agendado (nenhum envio feito). */
export function isWaitingSchedule(b: { status?: string; next_run_at?: string | null; sent_count?: number }, now: Date = new Date()): boolean {
  const t = b?.next_run_at ? Date.parse(b.next_run_at) : NaN;
  return ['pending', 'paused'].includes(String(b?.status || '').toLowerCase()) && !(b?.sent_count > 0) && !Number.isNaN(t) && t > now.getTime();
}

/** Valor padrão do campo: daqui a 1 hora, no fuso local. */
export function defaultScheduleValue(now: Date = new Date()): string {
  const d = new Date(now.getTime() + 60 * 60 * 1000);
  d.setSeconds(0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
