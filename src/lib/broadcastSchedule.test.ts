import { describe, it, expect } from 'vitest';
import { resolveBroadcastStart, resumeRunAt, isWaitingSchedule } from './broadcastSchedule';

const now = new Date('2026-12-14T15:00:00');
describe('agendamento do disparo', () => {
  it('sem agendamento começa agora', () => {
    const r = resolveBroadcastStart(false, '', now);
    expect(r.ok && r.startAt.getTime()).toBe(now.getTime());
  });
  it('agendado começa no horário escolhido', () => {
    const r = resolveBroadcastStart(true, '2026-12-14T18:30', now);
    expect(r.ok && r.scheduled && r.startAt.getTime()).toBe(new Date('2026-12-14T18:30').getTime());
  });
  it('recusa horário passado ou vazio', () => {
    expect(resolveBroadcastStart(true, '2026-12-14T14:00', now).ok).toBe(false);
    expect(resolveBroadcastStart(true, '', now).ok).toBe(false);
  });
  it('retomar mantém agendamento futuro e senão começa agora', () => {
    expect(resumeRunAt('2026-12-14T20:00:00.000Z', new Date('2026-12-14T10:00:00Z'))).toBe('2026-12-14T20:00:00.000Z');
    expect(resumeRunAt('2026-12-14T09:00:00.000Z', new Date('2026-12-14T10:00:00Z'))).toBe('2026-12-14T10:00:00.000Z');
  });
  it('identifica campanha aguardando horário', () => {
    expect(isWaitingSchedule({ status: 'pending', next_run_at: '2026-12-14T20:00:00Z', sent_count: 0 }, new Date('2026-12-14T10:00:00Z'))).toBe(true);
    expect(isWaitingSchedule({ status: 'running', next_run_at: '2026-12-14T20:00:00Z', sent_count: 3 }, new Date('2026-12-14T10:00:00Z'))).toBe(false);
  });
});
