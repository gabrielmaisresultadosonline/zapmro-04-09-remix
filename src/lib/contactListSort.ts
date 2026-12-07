export type ContactListOrder = 'recent_saved' | 'oldest_saved' | 'last_interaction' | 'name';
export type ContactListPeriod = 'all' | 'today' | '7d' | '30d';

const time = (value: unknown) => {
  const t = value ? Date.parse(String(value)) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/** Filtra pelo período em que o contato foi salvo e ordena a Lista de Contatos. */
export function sortAndFilterContactList<T extends { created_at?: string | null; last_interaction?: string | null; last_message_received_at?: string | null; name?: string | null; wa_id?: string | null }>(
  rows: T[], order: ContactListOrder, period: ContactListPeriod, now = Date.now(),
): T[] {
  let list = rows;
  if (period !== 'all') {
    let start: number;
    if (period === 'today') { const d = new Date(now); d.setHours(0, 0, 0, 0); start = d.getTime(); }
    else start = now - (period === '7d' ? 7 : 30) * 24 * 60 * 60 * 1000;
    list = list.filter((c) => time(c.created_at) >= start);
  }
  const sorted = [...list];
  if (order === 'recent_saved') sorted.sort((a, b) => time(b.created_at) - time(a.created_at));
  else if (order === 'oldest_saved') sorted.sort((a, b) => time(a.created_at) - time(b.created_at));
  else if (order === 'last_interaction') sorted.sort((a, b) => time(b.last_interaction || b.last_message_received_at) - time(a.last_interaction || a.last_message_received_at));
  else sorted.sort((a, b) => String(a.name || a.wa_id || '').localeCompare(String(b.name || b.wa_id || ''), 'pt-BR'));
  return sorted;
}
